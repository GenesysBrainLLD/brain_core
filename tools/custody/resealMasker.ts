// The masker's custody sealed again for a new recovery key, offline, on the installation's host, where the recovery key is lost while
// the masker lives (services/masker/src/custody/resealBackup.ts):
//   ./tools/node tools/custody/resealMasker.ts <live secrets document> <new recovery public key> <new backup>
// The live document's K_wrap ring sealed for the new key's public part, as PEM or a public JWK; the document left as it is, nothing
// restarted. One line: the new backup's path, its kid (the new key's thumbprint), the environment and the ring's size, nothing of the
// document; exit 0, 1 refused, 2 a wrong usage (command.ts).

import { invokedAsScript } from '../script.ts';
import { runCommand } from './command.ts';
import { writeResealedBackup } from '../../services/masker/src/custody/resealBackup.ts';

if (invokedAsScript(import.meta.filename)) {
    await runCommand('resealMasker.ts <live secrets document> <new recovery public key> <new backup>', 3, 'masker_custody_reseal_refused', async ([live, recoveryPublicKey, backup]) => {
        const done = await writeResealedBackup({ live, recoveryPublicKey, backup }, Math.floor(Date.now() / 1000));
        return { event: 'masker_custody_resealed', backup, kid: done.kid, env: done.env, ringKeys: done.ringKeys };
    });
}
