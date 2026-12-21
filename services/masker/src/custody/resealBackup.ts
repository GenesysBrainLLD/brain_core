// The masker's custody sealed again for a new recovery key, offline, on the installation's host: where the recovery key is lost while
// the masker lives, the K_wrap ring its live secrets document holds -- that ring whole, never a new one -- sealed for the new key's public
// part by backupOf and sealBackup (backup.ts), the private part never on the host. The document is read as the masker reads it
// (secretStore.ts, fileSecretStore: no link, its owner's alone) and nothing of it is written, copied or said; the backup is written once,
// beside nothing it would replace, mode 0600, the old one left as it is. What it says is the backup's kid -- the new key's RFC 7638
// thumbprint, which names the key a restore opens it with (restoreDocument.ts) --, the environment and the ring's size.
// tools/custody/resealMasker.ts runs it.

import { createPublicKey } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { ecPublicKey, thumbprint, type EcPublicJwk, type Env } from '../../../../packages/anchor/src/index.ts';
import { SettingRefused, settingFileText } from '../../../../packages/masker-wire/src/settingFiles.ts';
import { backupOf, sealBackup } from './backup.ts';
import { fileSecretStore } from './secretStore.ts';

/** A text that is one PEM block and nothing beside it, RFC 7468's strict form as openssl and node:crypto write one: its label, its lines. */
const PEM_BLOCK = /^-----BEGIN ([A-Z0-9 ]+)-----\r?\n(?:[A-Za-z0-9+/=]+\r?\n)+-----END \1-----$/;
/** The end of a private key's PEM label, whatever its form (RFC 7468: PKCS#8, encrypted or not; SEC1's and RSA's legacy labels). */
const PRIVATE_LABEL = /PRIVATE KEY-----/;
/** The two refusals of the public part, each the command's words for its form, never a byte of what the file held. */
const PRIVATE = 'a private key where the recovery key\'s public part goes: its public part alone reaches the host';
const NOT_PUBLIC = 'the recovery key\'s public part is a P-256 key, as one PEM block of SPKI or as a public JWK of exactly crv, kty, x and y';

/** Whether a parsed JSON value is an object holding a JWK's private member, `d` (RFC 7518, 6.2.2.1). */
const holdsPrivate = (value: unknown): boolean => value !== null && typeof value === 'object' && Object.hasOwn(value, 'd');

/**
 * The recovery key's public part as its holder hands it to the host: one PEM block of SPKI, as `openssl pkey -pubout` writes it, or a
 * public JWK; either held to the anchor's one grammar of a P-256 key (ecPublicKey). A private key in any of its forms is refused before
 * anything else is read of it -- a private PEM block anywhere in the text, a JWK holding `d`, alone or as the TEST provisioning keeps it.
 */
export function recoveryPublicKeyOf(text: string): EcPublicJwk {
    if (PRIVATE_LABEL.test(text)) throw new TypeError(PRIVATE);
    const pem = PEM_BLOCK.exec(text.trim());
    let jwk: unknown;
    if (pem !== null) {
        if (pem[1] !== 'PUBLIC KEY') throw new TypeError(NOT_PUBLIC);
        try {
            jwk = createPublicKey({ key: pem[0], format: 'pem' }).export({ format: 'jwk' });
        } catch {
            throw new TypeError(NOT_PUBLIC);
        }
    } else {
        try {
            jwk = JSON.parse(text);
        } catch {
            throw new TypeError(NOT_PUBLIC);
        }
        if (holdsPrivate(jwk) || holdsPrivate((jwk as { jwk?: unknown } | null)?.jwk)) throw new TypeError(PRIVATE);
    }
    const key = ecPublicKey(jwk);
    if (key === null) throw new TypeError(NOT_PUBLIC);
    return key.jwk;
}

/** The files the command reads, and the one it writes. */
export type ResealPaths = { readonly live: string; readonly recoveryPublicKey: string; readonly backup: string };

/** What the command says: the new backup's kid, the environment, and how many keys its ring holds. */
export type Resealed = { readonly kid: string; readonly env: Env; readonly ringKeys: number };

/**
 * The live document's ring sealed at `created`, in seconds, for the public part the file holds, and written where nothing is, mode 0600:
 * the public part read and judged first, then the document, as the masker reads it, opened for reading alone.
 */
export async function writeResealedBackup(paths: ResealPaths, created: number): Promise<Resealed> {
    const text = settingFileText('recovery public key', paths.recoveryPublicKey, 'public');
    if (text === null) throw new SettingRefused('recovery public key', 'unreadable');
    const recipient = recoveryPublicKeyOf(text);
    const secrets = await fileSecretStore(paths.live).load();
    writeFileSync(paths.backup, `${sealBackup(backupOf(secrets, created), recipient)}\n`, { mode: 0o600, flag: 'wx' });
    return { kid: thumbprint(recipient), env: secrets.env, ringKeys: secrets.wrapKeys.keys.size };
}
