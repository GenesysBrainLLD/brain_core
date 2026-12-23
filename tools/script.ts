// Whether a tool's module is the script this process was started with, or a module another one imported.
//
// A tool here is both: a command, and a module its tests and other tools import. So each decides at its
// foot whether to run, and two ways of deciding are wrong. Most gates' entry modules are called check.ts,
// so `argv[1].endsWith('check.ts')` matches the importer too, and runs a gate's main block as a side
// effect of a shared helper. And argv[1] compared with import.meta.filename as given differs through a
// symbolic link -- /tmp on macOS is one --: argv[1] is the link, and the filename the module's real path,
// since Node resolves the script's links before it loads it, so the main block never runs and the tool
// exits 0 with nothing printed (script.test.ts).

import { existsSync, realpathSync } from 'node:fs';

/**
 * The program this process runs, by its path as Node holds it; empty where it runs none, as under -e. It is for one that says which it is, such
 * as a module Node preloads: a module that asks whether it is the program itself asks invokedAsScript.
 */
export const programRun = (): string => process.argv[1] ?? '';

/**
 * Whether the module whose import.meta.filename is `filename` is the script this process runs, compared as real paths on
 * both sides: through a link argv[1] is not the module's filename, and under --preserve-symlinks-main the filename is the
 * link. An argv[1] naming no file is not the module. Not import.meta.main, which Node has only since 24.2; package.json admits 24.0.
 */
export function invokedAsScript(filename: string): boolean {
    const invoked = process.argv[1];
    return invoked !== undefined && existsSync(invoked) && realpathSync(invoked) === realpathSync(filename);
}
