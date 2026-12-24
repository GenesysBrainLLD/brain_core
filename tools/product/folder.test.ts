// What the two commands that take a folder of ./tools/up's share (folder.ts), on folders as a start leaves them (testing/startedFolder.ts): whose
// keys are made, and which folder is refused for one it lacks; and until when its certificates hold. The commands themselves are up.test.ts's and renew.test.ts's. Needs no server. TEST MATERIAL ONLY.
//
// @lesson -- red where new keys are made beside a database, or a folder without one of its own is taken for
// whole; or where another end than the first is told.

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { VALIDITY_DAYS, provisionDev, renewDev } from '../../services/masker/src/custody/testing/provision.ts';
import { HANDED_FOR, UpRefused, certifiedIn, certifiedUntil, isFirstRun, materialIn, refuseMissing } from './folder.ts';
import { startedFolders, type StartedFolders } from './testing/startedFolder.ts';

const DAY_S = 86_400;
const TERM_S = VALIDITY_DAYS['ingress-p256'] * DAY_S;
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

test('@lesson until when the certificates hold is the first end of a key in service, by its last certificate, in the masker\'s file or in what the core serves', () => {
    const [early, late] = [NOW + 10 * DAY_S, NOW + 20 * DAY_S];
    const { secrets } = certifiedIn(folders.startedAt(NOW));
    const at = (now: number) => renewDev({ secrets: { ...secrets, certificates: [] }, anchor: { principal: [], recovery: [] }, served: [] }, { now });
    const [first, second] = [at(early - TERM_S), at(late - TERM_S)];
    assert.deepEqual([certifiedUntil(first), certifiedUntil(second)], [early, late]);
    assert.equal(certifiedUntil({ ...second, secrets: first.secrets }), early, 'the masker\'s end first');
    assert.equal(certifiedUntil({ ...second, served: first.served }), early, 'the core\'s end first');
    const both = [...second.served, ...first.served];
    assert.equal(certifiedUntil({ ...second, secrets: { ...second.secrets, certificates: both }, served: both }), late, 'one that ended beside one that holds');
    assert.equal(certifiedUntil({ ...second, served: [second.served[0]!, first.served[1]!] }), early, 'either key\'s');
    const another = provisionDev({ now: early - TERM_S - DAY_S }).secrets;
    const retired = { ...second.secrets, keys: { ...second.secrets.keys, 'ingress-p256': [...second.secrets.keys['ingress-p256'], { ...another.keys['ingress-p256'][0]!, state: 'retired' as const }] }, certificates: [...second.served, another.certificates[0]!] };
    assert.equal(certifiedUntil({ ...second, secrets: retired }), late, 'a retired key\'s asks nothing');
});
