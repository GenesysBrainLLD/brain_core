// Applies the identity provider's configuration (tools/idp/keycloak.ts) to an instance, and prints what the core reads of it from its
// environment, the secret aside. Run it again: a second run changes nothing and says `kept` for every part. A TEST instance gets its time
// realm too, the same description on lifetimes of seconds, where the oracle runs the time scenarios (tools/idp/lifetimes.ts). The
// instance and the rest of what it is told come from its environment, which settings.ts reads.

import { applyRealm, deploymentEnvironment, timeRealmOf } from './keycloak.ts';
import { TIME_REALM_LIFETIMES } from './lifetimes.ts';
import { SettingRefused, readApplySettings, type ApplySettings } from './settings.ts';

function settingsOrExit(): ApplySettings {
    try {
        return readApplySettings(process.env);
    } catch (error) {
        if (!(error instanceof SettingRefused)) throw error;
        process.stderr.write(`tools/idp/apply.ts: ${error.message} (deploy/README.md, section 1)\n`);
        process.exit(2);
    }
}

const { instance, realm } = settingsOrExit();
for (const { part, action } of await applyRealm(instance, realm)) process.stdout.write(`${action.padEnd(8)}${part}\n`);
if (realm.testSecret !== null) {
    const time = { ...instance, realm: timeRealmOf(instance.realm) };
    for (const { part, action } of await applyRealm(time, { ...realm, lifetimes: TIME_REALM_LIFETIMES })) {
        process.stdout.write(`${action.padEnd(8)}${time.realm}: ${part}\n`);
    }
}
process.stdout.write('\n# what the core reads of this instance, its client\'s secret aside (the file GENESYSBRAIN_OIDC_CLIENT_SECRET_FILE names)\n');
for (const [name, value] of Object.entries(deploymentEnvironment(instance))) process.stdout.write(`${name}=${value}\n`);
