// The release this tree is: `version` in the repository's package.json, the one place a person writes it, read here for the declaration
// (`info.version`), from which the emitted documents, the clients' tables, both SDKs, the CLI and both MCP servers have it; the Python
// project's is written by the clients' generator (tools/clients/generate.ts). Between two releases it is the next one's number and -dev.
// tools/clients/release.test.ts holds every place to it. No client reads this module: each has the release in its table.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { RELEASE_FORM } from './userAgent.ts';

/** `version` as package.json's text gives it, or a TypeError for one of no release's form. */
export function releaseOf(packageJson: string): string {
    const { version } = JSON.parse(packageJson) as { readonly version?: unknown };
    if (typeof version !== 'string' || !new RegExp(`^${RELEASE_FORM}$`).test(version)) throw new TypeError('package.json names no release in version: its three numbers, and -dev between two releases');
    return version;
}

export const RELEASE = releaseOf(readFileSync(join(import.meta.dirname, '..', '..', '..', 'package.json'), 'utf8'));
