// The masker's custody restored offline, on the recovery key's holder's machine:
//   ./tools/node tools/custody/restoreMasker.ts <backup> <recovery key> <fresh secrets document> <restored secrets document>
// One line: the environment and the restored ring's kid, never a key; exit 0, 1 refused, 2 a wrong usage (command.ts).

import { invokedAsScript } from '../script.ts';
import { runCommand } from './command.ts';
import { writeRestoredSecrets } from '../../services/masker/src/custody/restoreDocument.ts';

if (invokedAsScript(import.meta.filename)) {
    await runCommand('restoreMasker.ts <backup> <recovery key> <fresh secrets document> <restored secrets document>', 4, 'masker_custody_refused', ([backup, recoveryKey, fresh, restored]) => {
        const done = writeRestoredSecrets({ backup, recoveryKey, fresh, restored });
        return { event: 'masker_custody_restored', env: done.env, wrapKid: done.wrapKid, restored };
    });
}
