// TEST MATERIAL ONLY. What ./tools/up makes in its folder at its first run, and finds at the next: the masker's secrets and its test anchor,
// as its own provisioning tool writes them (services/masker/src/custody/testing/provision.ts), with the certificates the core serves, public;
// the mTLS authority of the channel and the two services' identities under it; an authority for localhost and the certificates of the edge
// and of the identity provider's double; the tickets' key; the secret of the core's client at that double, and its person, who signs in;
// the key the core and the masker give the models' double.
// Made whole beside and then put in place, so that a run cut short leaves none half made. A process of its own, run by path:
// `material.ts <folder>`. No production key is ever made here, and none of these is printed.

import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { SERVICE_IDENTITY } from '../../../packages/masker-wire/src/index.ts';
import { keyPem, testAuthority, testIdentity } from '../../../packages/masker-wire/src/testing/certificates.ts';
import { CLIENT_SECRET } from '../../../services/core/src/session/testing/identityProvider.ts';
import { provisionDev, writeDevProvision } from '../../../services/masker/src/custody/testing/provision.ts';

const SECRET = 0o600;

async function make(folder: string): Promise<void> {
    const place = (...path: string[]) => join(folder, ...path);
    const paths = await writeDevProvision(place('masker'), place('recovery'), provisionDev({ now: Math.floor(Date.now() / 1000) }));
    for (const name of ['channel', 'localhost', 'core', 'provider']) mkdirSync(place(name), { mode: 0o700 });
    const write = (path: string, text: string, mode = SECRET) => writeFileSync(path, text, { mode, flag: 'wx' });

    const channel = testAuthority();
    write(place('channel', 'ca.pem'), channel.ca);
    for (const name of ['core', 'masker'] as const) {
        const peer = channel.issue(SERVICE_IDENTITY[name]);
        write(place('channel', `${name}.pem`), peer.cert);
        write(place('channel', `${name}.key`), peer.key);
    }
    const authority = testIdentity({ commonName: 'TEST localhost authority' });
    write(place('localhost', 'ca.pem'), authority.certificate);
    for (const name of ['edge', 'provider']) {
        const leaf = testIdentity({ commonName: 'localhost', issuer: authority, dnsName: 'localhost' });
        write(place('localhost', `${name}.pem`), leaf.certificate);
        write(place('localhost', `${name}.key`), keyPem(leaf));
    }
    const { certificates } = JSON.parse(readFileSync(paths.secrets, 'utf8')) as { readonly certificates: readonly string[] };
    write(place('core', 'masker-certificates.json'), `${JSON.stringify({ certificates }, null, 1)}\n`);
    write(place('core', 'ticket-key'), `${randomBytes(32).toString('base64url')}\n`);
    write(place('core', 'owner-key'), `${randomBytes(32).toString('base64url')}\n`);
    write(place('core', 'identity-client-secret'), `${CLIENT_SECRET}\n`);
    write(place('core', 'models-key'), `TEST-${randomBytes(16).toString('hex')}\n`);
    write(place('provider', 'person.json'), `${JSON.stringify({ subject: 'person', password: `TEST${randomBytes(12).toString('hex')}` })}\n`);
}

const folder = process.argv[2] ?? '';
const making = join(folder, 'material.making');
rmSync(making, { recursive: true, force: true });
mkdirSync(making, { mode: 0o700 });
await make(making);
renameSync(making, join(folder, 'material'));
