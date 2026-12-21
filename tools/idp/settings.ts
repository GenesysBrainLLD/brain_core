// What tools/idp/apply.ts is told by its environment, read whole before the instance is asked anything: the first setting missing or wrong
// refused by its name, never with its value. THE CORE'S ORIGIN is where the provider sends a person back, her code with her, after a
// sign-in of the core's own: a deployment says it, held to one exact origin, and its realm is not made without it. A TEST realm stands for
// no deployment: told none, it takes one under a name reserved for tests, which nobody can register.

import { originProblem } from '../../packages/seal/src/htu.ts';
import type { Instance, RealmOptions } from './keycloak.ts';

/** The origin a TEST realm's core has where its environment says none. */
export const TEST_CORE_ORIGIN = 'https://core.example.test';

/** A setting missing or wrong: its name and why. */
export class SettingRefused extends Error {}

export type ApplySettings = { readonly instance: Instance; readonly realm: RealmOptions };

/** Why `origin` is not the one origin a code may go back to, or null: an origin as the core holds its own, with no path and no wildcard. */
function coreOriginProblem(origin: string): string | null {
    if (origin.includes('*')) return 'it holds a wildcard';
    return originProblem(origin) ?? (new URL(origin).origin === origin ? null : 'it holds a path');
}

export function readApplySettings(environment: Readonly<Record<string, string | undefined>>): ApplySettings {
    const given = (name: string): string | null => environment[name] || null;
    const required = (name: string): string => {
        const value = given(name);
        if (value === null) throw new SettingRefused(`${name} is required`);
        return value;
    };
    const instance = {
        url: required('GENESYSBRAIN_IDP_URL'), realm: required('GENESYSBRAIN_IDP_REALM'),
        adminUsername: required('GENESYSBRAIN_IDP_ADMIN_USERNAME'), adminPassword: required('GENESYSBRAIN_IDP_ADMIN_PASSWORD'),
    };
    if (URL.parse(instance.url)?.protocol !== 'https:') throw new SettingRefused('GENESYSBRAIN_IDP_URL must be https: the core\'s port refuses any other scheme');
    // A TEST realm has the oracle's clients too, and one of them a secret of its own.
    const testSecret = environment.GENESYSBRAIN_IDP_TEST_CLIENTS === '1' ? required('GENESYSBRAIN_IDP_TEST_CLIENT_SECRET') : null;
    const coreSecret = required('GENESYSBRAIN_IDP_CORE_CLIENT_SECRET');
    const originName = 'GENESYSBRAIN_IDP_CORE_ORIGIN';
    const coreOrigin = testSecret === null ? required(originName) : given(originName) ?? TEST_CORE_ORIGIN;
    const problem = coreOriginProblem(coreOrigin);
    if (problem !== null) throw new SettingRefused(`${originName} must be the core's public origin, https://<host> and nothing after it: ${problem}`);
    return { instance, realm: { coreSecret, coreOrigin, testSecret } };
}
