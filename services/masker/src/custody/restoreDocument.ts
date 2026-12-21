// The masker's custody restored offline: a new masker's secrets document -- its own key pairs, K_cont and
// certificates, from a ceremony or the TEST provisioning -- given the K_wrap ring its backup holds, the backup opened by the recovery key on
// the machine of whoever holds it, which it never leaves (backup.ts, restoredDocument). The document is written once, beside nothing it
// would replace, for its owner alone; what it says is the environment and the ring's kid, never a key. tools/custody/restoreMasker.ts runs it.

import { createPrivateKey, type KeyObject } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { SettingRefused, settingFileText } from '../../../../packages/masker-wire/src/settingFiles.ts';
import { openBackup, restoredDocument, softwareRecipient } from './backup.ts';
import { parseSecrets, secretsText, type SecretsDocument } from './secretStore.ts';

/** The first line of a PKCS#8 private key's PEM, unencrypted (RFC 7468, 10), as `openssl genpkey` writes one. */
const PKCS8_PEM_HEAD = '-----BEGIN PRIVATE KEY-----';

/**
 * The recovery key's file as its holder keeps it: a PKCS#8 PEM, as `openssl genpkey` writes one; the TEST provisioning's `{"jwk": ...}`
 * beside its note; or a private JWK alone: a P-256 key.
 */
export function recoveryKeyOf(text: string): KeyObject {
    let key: KeyObject;
    if (text.trimStart().startsWith(PKCS8_PEM_HEAD)) {
        try {
            key = createPrivateKey({ key: text, format: 'pem' });
        } catch {
            throw new TypeError('the recovery key\'s PEM is no PKCS#8 key node:crypto reads');
        }
    } else {
        let parsed: unknown;
        try {
            parsed = JSON.parse(text);
        } catch {
            throw new TypeError('the recovery key\'s file is no PKCS#8 PEM and no JSON');
        }
        const jwk = (parsed as { jwk?: unknown } | null)?.jwk ?? parsed;
        key = createPrivateKey({ key: jwk as never, format: 'jwk' });
    }
    if (key.asymmetricKeyType !== 'ec' || key.asymmetricKeyDetails?.namedCurve !== 'prime256v1') throw new TypeError('a recovery key is a P-256 private key');
    return key;
}

/** The restored document's text: the fresh document's own, its ring the backup's. */
export function restoredSecretsText(backup: string, recoveryKey: KeyObject, freshText: string): { readonly text: string; readonly env: string; readonly wrapKid: string } {
    parseSecrets(freshText);
    const fresh = JSON.parse(freshText) as SecretsDocument;
    const content = openBackup(backup.trim(), softwareRecipient(recoveryKey));
    const text = secretsText(restoredDocument(fresh, content));
    return { text, env: content.env, wrapKid: content.wrapKeys.current };
}

export type RestorePaths = { readonly backup: string; readonly recoveryKey: string; readonly fresh: string; readonly restored: string };

/** The files read as secrets' files are -- their owner's alone --, the restored document written where nothing is, mode 0600. */
export function writeRestoredSecrets(paths: RestorePaths): { readonly env: string; readonly wrapKid: string } {
    const read = (name: string, path: string): string => {
        const text = settingFileText(name, path, 'secret');
        if (text === null) throw new SettingRefused(name, 'unreadable');
        return text;
    };
    const { text, env, wrapKid } = restoredSecretsText(read('backup', paths.backup), recoveryKeyOf(read('recovery key', paths.recoveryKey)), read('fresh document', paths.fresh));
    writeFileSync(paths.restored, text, { mode: 0o600, flag: 'wx' });
    return { env, wrapKid };
}
