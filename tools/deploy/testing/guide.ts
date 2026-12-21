// The shell blocks of the deploy's guide, for the lessons that run them as an operator pastes them.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { REPO } from './manifests.ts';

/** The one block of the guide's that holds `mark`. */
export function guideBlock(mark: string): string {
    const blocks = [...readFileSync(join(REPO, 'deploy/README.md'), 'utf8').matchAll(/^```sh\n([\s\S]*?)^```$/gm)].map(([, block]) => block as string).filter((block) => block.includes(mark));
    assert.equal(blocks.length, 1, `one block of the guide holds ${mark}`);
    return blocks[0] as string;
}
