// The client software as the licence names it (LICENSE.md, "Client Software"): the folders of the repository that whoever has a program may
// use, copy, change and hand on in it. Read from the licence, the one place that says them.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/** The folders of a tree that its licence names as the client software. */
export function clientSoftware(repo: string): readonly string[] {
    const [, paragraph = ''] = /^## Client Software\n\n(.+)$/mu.exec(readFileSync(join(repo, 'LICENSE.md'), 'utf8')) ?? [];
    return [...paragraph.matchAll(/`([^`]+)\/`/gu)].map(([, folder]) => folder as string);
}
