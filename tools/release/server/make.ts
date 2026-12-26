// `./tools/server-check make <folder>`: what the check of a release on a server needs and the guide does not give, in <folder>/server, made
// whole or not at all. The check's id, by which what it brings is told from another check's (id); an authority of its own (authority/), its key
// thrown away once it has signed a certificate for each name; the manifests of the issuer, of the stand-in for the models and of the names,
// beside the stand-in's files and every secret of theirs, for `up` to apply (cluster/); the component that has the installation trust that
// authority (trust/); the files the installation's folder takes from here, as the guide names them (given/); and what the program and the
// rehearsal are told (program.env). Each file is its user's alone, and no secret is printed.

import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { documentsOf } from '../../copies/yaml.ts';
import { APP_CLIENT } from '../../idp/keycloak.ts';
import { SETTINGS } from '../../rehearsal/environment.ts';
import { OWN_SETTINGS } from '../installation/settings.ts';
import { Stopped } from './cluster.ts';
import { CLIENT_ADDRESS, NAMES, NO_ID_YET, REALM, REHEARSAL_CLIENT, clientDocument, partsOf } from './names.ts';

const REPO = join(import.meta.dirname, '..', '..', '..');
/** The days a certificate of the check lasts, and its authority with them: a check takes a day. */
const DAYS = 90;

/** A secret of 32 random bytes, in letters that a command's line and a form take as they are. */
const random = (): string => randomBytes(32).toString('base64url');

/** openssl run as the guide runs it, where the files are; what it cannot do said in its own last line. */
function openssl(at: string, ...args: readonly string[]): void {
    const { status, stderr, error } = spawnSync('openssl', args, { cwd: at, encoding: 'utf8' });
    if (status !== 0) throw new Stopped(`openssl ${args[0]}: ${error?.message ?? stderr.trim().split('\n').at(-1)}`, 'install OpenSSL 3, and run this again: nothing was made');
}

/** What the program and the rehearsal read of their environment (tools/rehearsal/environment.ts, tools/release/installation/settings.ts), for a check in `folder`. */
export const programSettings = (folder: string): Readonly<Record<string, string>> => ({
    NODE_EXTRA_CA_CERTS: partsOf(folder).authority,
    [SETTINGS.core]: `https://${NAMES.core}`, [SETTINGS.edge]: `https://${NAMES.mcp}`, [SETTINGS.environment]: 'dev',
    [SETTINGS.anchor]: join(partsOf(folder).installation, 'secrets/masker/test-anchor.json'), [SETTINGS.ca]: partsOf(folder).authority,
    [SETTINGS.issuer]: `https://${NAMES.issuer}/realms/${REALM}`, [SETTINGS.appClient]: APP_CLIENT, [SETTINGS.issuerClient]: REHEARSAL_CLIENT,
    [SETTINGS.issuerSecretFile]: partsOf(folder).rehearsalSecret, [SETTINGS.mcpClient]: CLIENT_ADDRESS,
    [SETTINGS.audit]: join(folder, 'next/deploy/example/rehearsal/audits.sh'), [OWN_SETTINGS.kept]: join(folder, 'kept'),
    // The rehearsal's alone. A call to the stand-in costs nothing: its caps are bounds a run does not come near.
    [SETTINGS.counter]: 'http://127.0.0.1:9090', [SETTINGS.capModel]: '400', [SETTINGS.capVectors]: '400',
    [SETTINGS.python]: join(folder, 'next/packages/anchor/python/.venv/bin/python'), [SETTINGS.out]: join(folder, 'report'),
});

/** The files of the stand-in, by their paths in the repository, as its kustomization lists them. */
export function modulesOf(kustomization: string): readonly string[] {
    const [{ configMapGenerator }] = documentsOf(kustomization) as [{ configMapGenerator: Array<{ files: string[] }> }];
    return configMapGenerator.flatMap(({ files }) => files.map((file) => file.slice(file.indexOf('=code/') + '=code/'.length)));
}

/** The clones that the page has in the folder before `make`: its end removes the folder whole, so nothing that is not the check's may be in it. */
export const CLONES: readonly string[] = ['next', 'last', 'genesysbrain'];
/** How the folder is called where `make` puts its files until they are whole: one that is cut short leaves it. */
const HALF_MADE = /^\.server-\w{6}$/;

/** The check's own files in `<folder>/server`, which must not be there yet. */
export function make(folder: string, say: (line: string) => void): void {
    const { server, settings } = partsOf(folder);
    if (!existsSync(folder) || !statSync(folder).isDirectory()) throw new Stopped(`${folder} is not a folder`, `make it, for the check alone: install -d -m 0700 ${folder}`);
    if (existsSync(settings)) throw new Stopped(`${server} is there already, and is not made again over itself`, `go on with it: ./tools/server-check up ${folder}; or, to begin again, ./tools/server-check away ${folder}, whose last line says how`);
    const beside = readdirSync(folder).filter((name) => !CLONES.includes(name));
    if (beside.length > 0) {
        const half = beside.filter((name) => HALF_MADE.test(name)).map((name) => join(folder, name));
        throw new Stopped(`${folder} holds ${beside.join(', ')} beside the releases' clones, and the end of the check removes the folder whole`, `name a folder that is the check's alone, or take that out of this one; then run this again${
            half.length === 0 ? '' : `. A \`make\` cut short leaves such a folder as ${half.join(', ')}, the key of its authority in it: once you have seen that it is one, rm -rf ${half.join(' ')}`}`);
    }
    const id = `c${randomBytes(4).toString('hex')}`;
    const made = mkdtempSync(join(folder, '.server-'));
    try {
        const write = (path: string, text: string): void => { mkdirSync(join(made, dirname(path)), { recursive: true, mode: 0o700 }); writeFileSync(join(made, path), text, { mode: 0o600 }); };
        const read = (path: string): string => readFileSync(join(made, path), 'utf8');

        const signing = join(made, 'signing');
        mkdirSync(signing, { mode: 0o700 });
        openssl(signing, 'genpkey', '-algorithm', 'RSA', '-pkeyopt', 'rsa_keygen_bits:3072', '-out', 'ca.key');
        openssl(signing, 'req', '-x509', '-new', '-key', 'ca.key', '-sha256', '-days', String(DAYS), '-subj', '/CN=server-check authority',
            '-addext', 'basicConstraints=critical,CA:TRUE', '-addext', 'keyUsage=critical,keyCertSign,cRLSign', '-out', 'ca.pem');
        const authority = read('signing/ca.pem');
        /** A key and its certificate of the check's authority, for the names given. */
        const signed = (...names: readonly string[]): { readonly key: string; readonly certificate: string } => {
            write('signing/leaf.ext', `subjectAltName=${names.map((name) => `DNS:${name}`).join(',')}\nbasicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature,keyEncipherment\nextendedKeyUsage=serverAuth\n`);
            openssl(signing, 'genpkey', '-algorithm', 'RSA', '-pkeyopt', 'rsa_keygen_bits:3072', '-out', 'leaf.key');
            openssl(signing, 'req', '-new', '-key', 'leaf.key', '-subj', `/CN=${names[0]}`, '-out', 'leaf.csr');
            openssl(signing, 'x509', '-req', '-in', 'leaf.csr', '-CA', 'ca.pem', '-CAkey', 'ca.key', '-CAcreateserial', '-sha256', '-days', String(DAYS), '-extfile', 'leaf.ext', '-out', 'leaf.pem');
            return { key: read('signing/leaf.key'), certificate: read('signing/leaf.pem') };
        };
        const [core, mcp, issuer, provider] = [signed(NAMES.core), signed(NAMES.mcp), signed(NAMES.issuer), signed(NAMES.models, NAMES.host)];
        rmSync(signing, { recursive: true });
        write('authority/ca.pem', authority);

        write('id', `${id}\n`);
        for (const part of ['cluster', 'trust']) for (const file of readdirSync(join(import.meta.dirname, part))) write(`${part}/${file}`, readFileSync(join(import.meta.dirname, part, file), 'utf8').replaceAll(NO_ID_YET, id));
        for (const path of modulesOf(read('cluster/kustomization.yaml'))) write(`cluster/code/${path}`, readFileSync(join(REPO, path), 'utf8'));
        write('cluster/client.json', clientDocument(CLIENT_ADDRESS));
        for (const [name, { key, certificate }] of Object.entries({ provider, issuer })) { write(`cluster/secrets/${name}.pem`, certificate); write(`cluster/secrets/${name}.key`, key); }
        // With no newline after them: a pod is given every byte of the two files, and who signs in sends what `$(cat ...)` gives, which ends before one.
        for (const name of ['database-password', 'admin-password']) write(`cluster/secrets/${name}`, random());
        write('trust/authority.pem', authority);

        write('given/authorities.pem', authority);
        write('given/secrets/model-key', 'TEST-server-check\n');
        write('given/secrets/front/core.pem', `${core.certificate}${core.key}`);
        write('given/secrets/edge/edge.pem', mcp.certificate);
        write('given/secrets/edge/edge.key', mcp.key);

        write('rehearsal-client-secret', `${random()}\n`);
        write('program.env', `# What ./tools/installation and ./tools/rehearse are told of the installation under check (deploy/README.md, section 8), and the trust of its\n# names for every program of Node's: read into a shell by \`. ${partsOf(folder).settings}\`.\n${
            Object.entries(programSettings(folder)).map(([name, value]) => `export ${name}=${value}\n`).join('')}`);
        renameSync(made, server);
    } catch (error) {
        rmSync(made, { recursive: true, force: true });
        throw error;
    }
    say(`made ${server}: the check's authority and its certificates, its manifests, the installation's trust, and program.env; ${id} is the check's id`);
    say(`next: ./tools/server-check up ${folder}, as root on the host of the cluster (sections 1 and 2 of deploy/README.md)`);
}
