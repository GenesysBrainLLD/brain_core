// TEST MATERIAL ONLY. What ./tools/up makes in its folder at its first run, and finds at the next: the masker's secrets and its test anchor,
// as its own provisioning tool writes them (services/masker/src/custody/testing/provision.ts), with the certificates the core serves, public;
// the mTLS authority of the channel and the two services' identities under it; an authority for localhost and the certificates of the edge
// and of the identity provider's double; the tickets' key; the secret of the core's client at that double, and its person, who signs in;
// the key the core and the masker give the models' double.
// Made whole beside and then put in place, so that a run cut short leaves none half made. A process of its own, run by path:
// `material.ts <folder>`. And what ./tools/renew-certificates makes of it (renew.ts): the same keys, certified again. No production key is
// ever made here, and none of these is printed.

import { randomBytes } from 'node:crypto';
import { closeSync, fchmodSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { compileAnchor, parseCertificate, type AnchorSpec } from '../../../packages/anchor/src/index.ts';
import { SERVICE_IDENTITY } from '../../../packages/masker-wire/src/index.ts';
import { keyPem, testAuthority, testIdentity } from '../../../packages/masker-wire/src/testing/certificates.ts';
import { CLIENT_SECRET } from '../../../services/core/src/session/testing/identityProvider.ts';
import { parseSecrets, secretsText } from '../../../services/masker/src/custody/secretStore.ts';
import { checkCertified } from '../../../services/masker/src/custody/start.ts';
import { PROVISION_NOTE, provisionDev, renewDev, writeDevProvision } from '../../../services/masker/src/custody/testing/provision.ts';
import { invokedAsScript } from '../../script.ts';
import { CERTIFIED, UpRefused, certifiedIn, certifiedUntil, endedBy, materialIn, notWhole, renewingOf } from '../folder.ts';

const SECRET = 0o600;

/** The certificates' document the core serves (GENESYSBRAIN_CORE_MASKER_CERTIFICATES_FILE), as a file holds it. */
const servedText = (certificates: readonly string[]) => `${JSON.stringify({ certificates }, null, 1)}\n`;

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
    write(place('core', 'masker-certificates.json'), servedText(certificates));
    write(place('core', 'ticket-key'), `${randomBytes(32).toString('base64url')}\n`);
    write(place('core', 'owner-key'), `${randomBytes(32).toString('base64url')}\n`);
    write(place('core', 'identity-client-secret'), `${CLIENT_SECRET}\n`);
    write(place('core', 'models-key'), `TEST-${randomBytes(16).toString('hex')}\n`);
    write(place('provider', 'person.json'), `${JSON.stringify({ subject: 'person', password: `TEST${randomBytes(12).toString('hex')}` })}\n`);
}

/** Runs `write` on what a path names, and leaves on the disk what it wrote: a file's text, or a folder's names. */
function settled(path: string, flags: 'wx' | 'r', write: (file: number) => void = () => {}): void {
    const file = openSync(path, flags, SECRET);
    try {
        write(file);
        fsyncSync(file);
    } finally {
        closeSync(file);
    }
}

/**
 * The masker's keys of a held folder's material certified again from `now`, in seconds (renewDev), and until when their certificates hold.
 * What it makes is held to the masker's own check, its three files written beside the ones there and read back, and only then each put in its
 * place, the anchor's first: it takes the certificates before as well as the new, so that wherever this is cut short the masker starts as it
 * did, or on the new, and this run again brings it to its end. Every other file is left as it is. Refused, nothing changed: material that is
 * no TEST material of ./tools/up's, a certificate of a key it does not hold, or keys the masker does not start on.
 */
export function renewMaterial(folder: string, now: number): number {
    const found = certifiedIn(folder);
    const { env, note, keys } = found.secrets;
    if (env !== 'dev' || note !== PROVISION_NOTE) {
        throw new UpRefused(`${materialIn(folder, CERTIFIED.secrets)} holds other keys than the TEST ones ./tools/up makes, of the environment dev, the only ones this certifies: `
            + 'any other\'s owner certifies them, under the root they hold (deploy/README.md, section 4)');
    }
    for (const [file, certificates] of [[CERTIFIED.secrets, found.secrets.certificates], [CERTIFIED.served, found.served]] as const) {
        const another = certificates.map((certificate) => parseCertificate(certificate).body).find(({ use, kid }) => !keys[use].some((key) => key.kid === kid));
        if (another !== undefined) throw notWhole(folder, file, `certifies a key that ${CERTIFIED.secrets} does not hold, ${another.kid}`);
    }
    const renewed = renewDev(found, { now });
    const [anchor, secrets] = [`${JSON.stringify(renewed.anchor, null, 1)}\n`, secretsText(renewed.secrets)];
    try {
        checkCertified(parseSecrets(secrets), compileAnchor(JSON.parse(anchor) as AnchorSpec), now);
    } catch (error) {
        throw notWhole(folder, CERTIFIED.secrets, `holds keys the masker does not start on, ${(error as Error).message}`);
    }
    const files = [[CERTIFIED.anchor, anchor], [CERTIFIED.served, servedText(renewed.served)], [CERTIFIED.secrets, secrets]]
        .map(([file, text]) => ({ text, there: materialIn(folder, file as string), made: renewingOf(folder, file as string) }));
    try {
        for (const { text, there, made } of files) {
            settled(made, 'wx', (file) => {
                fchmodSync(file, statSync(there).mode & 0o777);
                writeFileSync(file, text as string);
            });
            if (readFileSync(made, 'utf8') !== text) throw new Error(`${made} does not read back as it was written`);
        }
        for (const { there, made } of files) {
            renameSync(made, there);
            settled(dirname(there), 'r');
        }
    } finally {
        for (const { made } of files) rmSync(made, { force: true });
    }
    return certifiedUntil(renewed);
}

if (invokedAsScript(import.meta.filename)) {
    const folder = process.argv[2] ?? '';
    const making = join(folder, 'material.making');
    try {
        rmSync(making, { recursive: true, force: true });
        mkdirSync(making, { mode: 0o700 });
        await make(making);
        renameSync(making, join(folder, 'material'));
    } catch (error) {
        process.stderr.write(`${endedBy(error, folder)}\n`);
        process.exitCode = 1;
    }
}
