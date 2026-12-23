// What the program is told of the installation it writes in and reads again, all from its environment: the rehearsal's own settings
// (tools/rehearsal/environment.ts) but for the counter's, the caps', the Python SDK's and the report's; the clone whose clients it calls,
// this tree's own unless given; and the folder it keeps what it wrote in. One missing or of another form is refused by its name, with
// every other such, before anything is asked.

import { existsSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { REPO } from '../../rehearsal/contracts.ts';
import { SETTINGS, placeOf, readerOf, type RehearsalSettings } from '../../rehearsal/environment.ts';

/** The settings that are the program's own, by their names. */
export const OWN_SETTINGS = Object.freeze({ clients: 'GENESYSBRAIN_INSTALLATION_CLIENTS', kept: 'GENESYSBRAIN_INSTALLATION_KEPT' });

export type InstallationSettings = ReturnType<typeof placeOf> & Pick<RehearsalSettings, 'appClient' | 'issuerClient' | 'issuerSecretFile'> & {
    /** The operator's reader of the audits, where one is given: without it a reading in clear's line is not read. */
    readonly audit: string | null;
    /** The root of the clone whose clients are called, its packages installed. */
    readonly clients: string;
    readonly kept: string;
};

export class InstallationSettingsRefused extends Error {
    readonly problems: readonly string[];
    constructor(problems: readonly string[]) {
        super(`the program's settings: ${problems.join('; ')}`);
        this.problems = problems;
    }
}

/** The settings `env` names, `writing` for the command that makes the folder it keeps, which must not be there; or every problem with them. */
export function installationSettingsOf(env: NodeJS.ProcessEnv, writing: boolean): InstallationSettings {
    const problems: string[] = [];
    const { named, file } = readerOf(env, problems);
    const place = placeOf(env, problems);
    const given = env[OWN_SETTINGS.clients] ?? '';
    const clients = given === '' ? REPO : given;
    if (!isAbsolute(clients) || !['packages/sdk/src/index.ts', 'apps/cli/src/gb.ts', 'node_modules'].every((path) => existsSync(join(clients, path)))) {
        problems.push(`${OWN_SETTINGS.clients}: the absolute path of a clone of the repository, its packages installed, is required`);
    }
    const settings: InstallationSettings = {
        ...place, clients, appClient: named(SETTINGS.appClient), issuerClient: named(SETTINGS.issuerClient), issuerSecretFile: file(SETTINGS.issuerSecretFile, 'secret'),
        audit: (env[SETTINGS.audit] ?? '') === '' ? null : file(SETTINGS.audit, 'program'), kept: named(OWN_SETTINGS.kept),
    };
    if (settings.kept !== '' && (!isAbsolute(settings.kept) || existsSync(settings.kept) === writing)) {
        problems.push(`${OWN_SETTINGS.kept}: ${writing ? 'an absolute path that does not exist yet' : 'the folder a writing of the program made'} is required`);
    }
    if (problems.length > 0) throw new InstallationSettingsRefused(problems);
    return settings;
}
