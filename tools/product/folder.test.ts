// What the two commands that take a folder of ./tools/up's share (folder.ts), on folders as a start leaves them (testing/startedFolder.ts): whose
// keys are made, and which folder is refused for one it lacks. The commands themselves are up.test.ts's and renew.test.ts's. Needs no server. TEST MATERIAL ONLY.
//
// @lesson -- red where new keys are made beside a database, or a folder without one of its own is taken for
// whole.

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { HANDED_FOR, UpRefused, certifiedIn, isFirstRun, materialIn, refuseMissing } from './folder.ts';
import { startedFolders, type StartedFolders } from './testing/startedFolder.ts';

const NOW = Math.floor(Date.now() / 1000);

let folders: StartedFolders;
before(() => { folders = startedFolders(); });
after(() => folders?.close());

test('@lesson keys are made for a folder that has none and names no database, and for no other; a folder that lacks one is refused by its name, those of a double where the double stands', () => {
    const empty = join(folders.root, 'empty');
    mkdirSync(empty);
    assert.deepEqual([isFirstRun(empty), isFirstRun(join(empty, 'not there'))], [true, true]);
    mkdirSync(join(empty, 'material.making'));
    assert.equal(isFirstRun(empty), true, 'a first run cut short');
    for (const name of ['database', 'database-url', 'material']) {
        const folder = join(folders.root, `with ${name}`);
        mkdirSync(folder);
        writeFileSync(join(folder, name), '');
        assert.equal(isFirstRun(folder), false, name);
    }
    for (const files of Object.values(HANDED_FOR)) {
        for (const file of files) {
            const folder = folders.startedAt(NOW);
            rmSync(materialIn(folder, file));
            assert.doesNotThrow(() => certifiedIn(folder), 'a start with no double hands it to nothing');
            assert.throws(() => refuseMissing(folder, files), (error) => error instanceof UpRefused && error.message.startsWith(`the folder's material is not as ./tools/up made it: ${materialIn(folder, file)} is not there. `), file);
        }
    }
    const without = folders.startedAt(NOW);
    for (const file of ['recovery/test-recovery-key.json', 'masker/test-backup.jwe', 'localhost/ca.pem']) rmSync(materialIn(without, file));
    assert.doesNotThrow(() => certifiedIn(without), 'what no process of a start reads may be kept elsewhere');
});
