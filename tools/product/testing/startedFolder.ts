// TEST MATERIAL ONLY. Folders as ./tools/up leaves them once it has started there, for the lessons of the two commands that take one
// (tools/product/folder.test.ts, tools/product/renew.test.ts): the material the start's own maker makes (material.ts), once a suite and
// copied into each, and the name of a database that is nowhere. Its certificates are of the instant a lesson gives, as a first run at that
// instant leaves them: the same keys certified once.

import { execFileSync } from 'node:child_process';
import { chmodSync, cpSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { secretsText, type SecretsDocument } from '../../../services/masker/src/custody/secretStore.ts';
import { renewDev } from '../../../services/masker/src/custody/testing/provision.ts';
import { CERTIFIED, certifiedIn, materialIn } from '../folder.ts';

export type StartedFolders = {
    /** Where a suite's folders are, for its own files too. */
    readonly root: string;
    /** The files of each, in their order. */
    readonly files: readonly string[];
    /** A folder first started at an instant, in seconds, its path one a shell must quote; its secrets otherwise as `change` makes them. */
    startedAt(at: number, change?: (secrets: SecretsDocument) => SecretsDocument): string;
    close(): void;
};

/** Every file under a folder, by its path in it, in their order. */
export const filesOf = (folder: string, at = ''): string[] => readdirSync(join(folder, at), { withFileTypes: true })
    .flatMap((entry) => (entry.isDirectory() ? filesOf(folder, join(at, entry.name)) : [join(at, entry.name)])).sort();

export function startedFolders(): StartedFolders {
    const root = realpathSync(mkdtempSync(join(tmpdir(), 'gb-folders-')));
    const made = join(root, 'made');
    mkdirSync(made, { mode: 0o700 });
    execFileSync(process.execPath, [join(import.meta.dirname, 'material.ts'), made]);
    writeFileSync(join(made, 'database'), 'genesysbrain_up_test\n', { mode: 0o600 });
    let folders = 0;
    return {
        root, files: filesOf(made), close: () => rmSync(root, { recursive: true, force: true }),
        startedAt(at, change = (secrets) => secrets) {
            const folder = join(root, `a folder ${folders += 1}`);
            cpSync(made, folder, { recursive: true });
            chmodSync(folder, 0o700);
            const { secrets, anchor, served } = renewDev({ secrets: { ...change(certifiedIn(folder).secrets), certificates: [] }, anchor: { principal: [], recovery: [] }, served: [] }, { now: at });
            for (const [file, text] of [[CERTIFIED.secrets, secretsText(secrets)], [CERTIFIED.anchor, JSON.stringify(anchor)], [CERTIFIED.served, JSON.stringify({ certificates: served })]] as const) writeFileSync(materialIn(folder, file), text);
            return folder;
        },
    };
}
