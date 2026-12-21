// TEST MATERIAL ONLY. The test roots' tool, how a developer sets up a dev masker's certificates. It mints a TEST anchor -- a main root
// and a recovery root -- into a file whose name (TEST_ANCHOR_FILE) and first member say TEST MATERIAL, which its reader requires both
// ways; the file is its owner's alone and written once, since certificates it signed would stop verifying under another. With that file
// it signs the certificate of a P-256 public key, verified by the anchor's own verifier at its nbf before it is printed and valid for
// DEFAULT_VALIDITY_DAYS unless told otherwise, and the main root's revocation. A production root is never made here: it lives offline,
// in a hardware token. No process, no network: a file in, a text out; --nbf defaults to the clock, read here alone.
// Usage: tools/node packages/anchor/src/testing/testRoots.ts mint <dir>
//        tools/node packages/anchor/src/testing/testRoots.ts certify <anchor file> <public JWK file> --env <env> --use <use> --ver <n>
//            [--min-ver <n>] [--nbf <seconds>] [--days <n>] [--replaces <kid>]
//        tools/node packages/anchor/src/testing/testRoots.ts revoke <anchor file>

import { createPrivateKey, createPublicKey } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { invokedAsScript } from '../../../../tools/script.ts';
import { ENVS, USES, thumbprint, type EcPublicJwk, type Env, type Use } from '../gbkey.ts';
import { acceptRevocation, compileAnchor, memoryAnchorState, verifyCertificate, type AnchorSpec } from '../verify.ts';
import { jwkOf, mintTestAnchor, signCertificate, signRevocation, type TestAnchor, type TestRoot } from './testAnchor.ts';

/** The name of the file a test anchor is written to: it says what it holds. */
export const TEST_ANCHOR_FILE = 'gbkey-test-anchor.TEST-MATERIAL.json';
/** The first member of that file, which says it again. */
export const TEST_MATERIAL_WARNING = 'TEST MATERIAL ONLY: the private keys of a test anchor, for a development masker and its clients. Never a production root: a production root lives in the owner\'s hardware token, offline.';
const FORMAT = 'gbkey-test-anchor/1';

/** The validities, in days: what a certificate is signed for unless told otherwise. */
export const DEFAULT_VALIDITY_DAYS: Readonly<Record<Use, number>> = Object.freeze({ 'ingress-p256': 90, 'reply-sign-p256': 90 });
const DAY = 86_400;

type RootFile = { readonly kid: string; readonly public: EcPublicJwk; readonly private: Record<string, string> };
type AnchorFile = { readonly warning: string; readonly format: string; readonly roots: { readonly main: RootFile; readonly recovery: RootFile }; readonly spec: AnchorSpec };

function rootFile(root: TestRoot): RootFile {
    const j = root.privateKey.export({ format: 'jwk' });
    return { kid: root.kid, public: root.jwk, private: { kty: 'EC', crv: 'P-256', x: root.jwk.x, y: root.jwk.y, d: j.d as string } };
}

/** A fresh test anchor written to `dir`, never over an earlier one, readable by its owner alone: its path and the anchor. */
export function mintTestAnchorFile(dir: string, floors: AnchorSpec['floors'] = {}): { readonly path: string; readonly anchor: TestAnchor } {
    const anchor = mintTestAnchor({ floors });
    const file: AnchorFile = { warning: TEST_MATERIAL_WARNING, format: FORMAT, roots: { main: rootFile(anchor.principal), recovery: rootFile(anchor.recovery) }, spec: anchor.spec };
    const path = join(dir, TEST_ANCHOR_FILE);
    writeFileSync(path, `${JSON.stringify(file, null, 1)}\n`, { mode: 0o600, flag: 'wx' });
    return { path, anchor };
}

function rootOf(file: RootFile, role: string): TestRoot {
    const privateKey = createPrivateKey({ key: file.private, format: 'jwk' });
    const jwk = jwkOf(createPublicKey(privateKey));
    if (thumbprint(jwk) !== file.kid) throw new TypeError(`the ${role} root's kid is not its key's thumbprint`);
    return { kid: file.kid, jwk, privateKey };
}

/** The test anchor of a file this tool wrote: refused unless its name and its first member say TEST MATERIAL. */
export function readTestAnchor(path: string): TestAnchor {
    if (basename(path) !== TEST_ANCHOR_FILE) throw new TypeError(`a test anchor is read only from a file named ${TEST_ANCHOR_FILE}`);
    const file = JSON.parse(readFileSync(path, 'utf8')) as AnchorFile;
    if (file.warning !== TEST_MATERIAL_WARNING || file.format !== FORMAT) throw new TypeError('the file does not say it is a test anchor\'s TEST MATERIAL');
    const principal = rootOf(file.roots.main, 'main');
    const recovery = rootOf(file.roots.recovery, 'recovery');
    if (file.spec.principal[0]?.kid !== principal.kid || file.spec.recovery[0]?.kid !== recovery.kid) throw new TypeError('the spec does not pin the file\'s roots');
    return { principal, recovery, spec: file.spec };
}

/** What a certificate of a key needs besides the key; the validity's length defaults to DEFAULT_VALIDITY_DAYS of its use. */
export type Terms = {
    readonly env: Env; readonly use: Use; readonly ver: number; readonly minVer?: number; readonly nbf: number;
    readonly days?: number; readonly replaces?: string | null;
};

/** The certificate of a public key, signed by the anchor's main root, verified with the anchor's verifier at its nbf. */
export function certifyPublicKey(anchor: TestAnchor, publicJwk: unknown, terms: Terms): string {
    if (!ENVS.includes(terms.env) || !USES.includes(terms.use)) throw new TypeError(`env is one of ${ENVS.join(', ')}, use one of ${USES.join(', ')}`);
    const pub = jwkOf(createPublicKey({ key: publicJwk as never, format: 'jwk' }));
    const days = terms.days ?? DEFAULT_VALIDITY_DAYS[terms.use];
    const certificate = signCertificate(anchor.principal, {
        env: terms.env, use: terms.use, kid: thumbprint(pub), pub, ver: terms.ver, min_ver: terms.minVer ?? terms.ver,
        nbf: terms.nbf, exp: terms.nbf + days * DAY, replaces: terms.replaces ?? null,
    });
    verifyCertificate(compileAnchor(anchor.spec), memoryAnchorState(), certificate, { env: terms.env, use: terms.use, now: terms.nbf });
    return certificate;
}

/** The main root's revocation, signed by the recovery root, accepted by the anchor's verifier before it is returned. */
export function revokeMainRoot(anchor: TestAnchor): string {
    const revocation = signRevocation(anchor.recovery, anchor.principal.kid);
    acceptRevocation(compileAnchor(anchor.spec), memoryAnchorState(), revocation);
    return revocation;
}

/** The command line: its arguments, the instant --nbf defaults to, and where it writes. */
export function main(argv: readonly string[], now: () => number, write: (text: string) => void): void {
    const [command, ...rest] = argv;
    const flags = new Map<string, string>();
    const positional: string[] = [];
    for (let i = 0; i < rest.length; i++) {
        if (rest[i].startsWith('--')) flags.set(rest[i].slice(2), rest[++i] ?? '');
        else positional.push(rest[i]);
    }
    const integer = (name: string, fallback?: number): number => {
        const text = flags.get(name);
        if (text === undefined && fallback !== undefined) return fallback;
        if (text === undefined || !/^[0-9]+$/.test(text)) throw new TypeError(`--${name} is an integer`);
        return Number(text);
    };
    if (command === 'mint' && positional.length === 1) {
        write(`${mintTestAnchorFile(positional[0]).path}\n`);
    } else if (command === 'certify' && positional.length === 2) {
        const terms: Terms = {
            env: flags.get('env') as Env, use: flags.get('use') as Use, ver: integer('ver'), minVer: flags.has('min-ver') ? integer('min-ver') : undefined,
            nbf: integer('nbf', now()), days: flags.has('days') ? integer('days') : undefined, replaces: flags.get('replaces') ?? null,
        };
        write(`${certifyPublicKey(readTestAnchor(positional[0]), JSON.parse(readFileSync(positional[1], 'utf8')), terms)}\n`);
    } else if (command === 'revoke' && positional.length === 1) {
        write(`${revokeMainRoot(readTestAnchor(positional[0]))}\n`);
    } else {
        throw new TypeError('usage: testRoots.ts mint <dir> | certify <anchor file> <public JWK file> --env <env> --use <use> --ver <n> [--min-ver <n>] [--nbf <s>] [--days <n>] [--replaces <kid>] | revoke <anchor file>');
    }
}

if (invokedAsScript(import.meta.filename)) {
    main(process.argv.slice(2), () => Math.floor(Date.now() / 1000), (text) => process.stdout.write(text));
}
