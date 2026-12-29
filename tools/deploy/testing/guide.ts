// The blocks of the deploy's guide, for the lessons that take them as an operator pastes them: a shell's run, a kustomization's lines applied.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { REPO } from './manifests.ts';

/** The one block of the guide's, of a shell's lines unless said otherwise, that holds `mark`: one inside a list, without the list's indent. */
export function guideBlock(mark: string, language: 'sh' | 'yaml' = 'sh'): string {
    const blocks = [...readFileSync(join(REPO, 'deploy/README.md'), 'utf8').matchAll(/^( *)```([a-z]*)\n([\s\S]*?)^\1```$/gm)]
        .filter(([, , of, block]) => of === language && (block as string).includes(mark)).map(([, indent, , block]) => (block as string).replaceAll(new RegExp(`^${indent}`, 'gm'), ''));
    assert.equal(blocks.length, 1, `one block of the guide holds ${mark}`);
    return blocks[0] as string;
}
