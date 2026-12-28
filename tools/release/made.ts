// What the commands that make the files of a release have in common (bills.ts, packages.ts): what stops one before it writes anything, the
// programs they call, uv at the version the CI pins, and the folder they fill at once or not at all.

import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { writtenOf, type Version } from '../compare/release.ts';

/** What stops a command before it writes anything, in the words of what to do. */
export class NotMade extends Error {}

/** The licence's own name, as its first line gives it. */
export const LICENCE = 'brain_core License 1.0';

/** A file of the repository as the release a tree is on its way to holds it; between two releases, as `main` does. */
export const publishedAt = (version: Version, path: string): string => `https://github.com/GenesysBrainLLD/brain_core/blob/${version.dev ? 'main' : `v${writtenOf(version)}`}/${path}`;

/** What a program writes on its output, run in a folder; refused where it fails, with what it said. */
export function output(folder: string, program: string, args: readonly string[], env: NodeJS.ProcessEnv = process.env): string {
    const { status, stdout, stderr, error } = spawnSync(program, args, { cwd: folder, encoding: 'utf8', maxBuffer: 1 << 28, env: { ...env, npm_config_update_notifier: 'false', UV_PYTHON_DOWNLOADS: 'never' } });
    if (status !== 0) throw new NotMade(`${program} ${args.join(' ')}: ${error?.message ?? (stderr.trim() || `exit ${status}`)}`);
    return stdout;
}

/** The place of the version of uv the CI runs, the one a release's files are made with. */
export const WORKFLOW = '.github/workflows/ci.yml';

/** The version of uv that a workflow's text installs, none where it installs none. */
export const uvIn = (workflow: string): string | undefined => /\/astral-sh\/uv\/releases\/download\/([\d.]+)\//.exec(workflow)?.[1];

/** uv's version, the one the CI pins: another is refused, which may write `what` otherwise. */
export function pinnedUv(repo: string, what: string): string {
    const pinned = uvIn(readFileSync(join(repo, WORKFLOW), 'utf8'));
    const version = /^uv (\S+)/.exec(spawnSync('uv', ['--version'], { encoding: 'utf8' }).stdout ?? '')?.[1];
    if (pinned === undefined || version !== pinned) throw new NotMade(`${version === undefined ? 'no uv answers on the PATH' : `the uv on the PATH is ${version}`}, and ${what} made with ${pinned}, which ${WORKFLOW} pins: https://github.com/astral-sh/uv/releases/tag/${pinned}`);
    return pinned;
}

/** Refuses a folder that holds anything: what another release left in it would go out with this one's. */
export function newOrEmpty(folder: string): void {
    if (existsSync(folder) && readdirSync(folder).length > 0) throw new NotMade(`${folder} is not empty: a file of another release left in it would go out with these: give a new folder`);
}

/** The files, each by its name, in a folder that is new or empty, all of them or none: a write that fails, on a full disk for one, leaves nothing. */
export function allOrNone(folder: string, files: Iterable<readonly [name: string, held: string | Uint8Array]>): void {
    mkdirSync(dirname(folder), { recursive: true });
    const aside = mkdtempSync(`${folder}-`);
    try {
        const whole = join(aside, basename(folder));
        mkdirSync(whole);
        for (const [name, held] of files) writeFileSync(join(whole, name), held);
        renameSync(whole, folder);
    } finally {
        rmSync(aside, { recursive: true, force: true });
    }
}
