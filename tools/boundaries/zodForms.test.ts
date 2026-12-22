import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { cruise, type ICruiseOptions, type IRegularForbiddenRuleType } from 'dependency-cruiser';

const config = createRequire(import.meta.url)('../../.dependency-cruiser.cjs') as { forbidden: IRegularForbiddenRuleType[]; options: ICruiseOptions };

/** zod as a sandbox installs it at `at`: its bare name and `zod/mini` the v4 form, `zod/v3` the other. */
const zodAt = (at: string): Record<string, string> => ({
    [`${at}/package.json`]: '{"name":"zod","version":"4.0.0","type":"module","exports":{".":"./index.js","./mini":"./mini/index.js","./v3":"./v3/index.js","./v4":"./v4/index.js"}}\n',
    [`${at}/index.js`]: "export * from './v4/index.js';\n",
    [`${at}/mini/index.js`]: "export * from '../v4/index.js';\n",
    [`${at}/v3/index.js`]: 'export const z = 3;\n',
    [`${at}/v4/index.js`]: 'export const z = 4;\n',
});

/** What the modules import, installed: zod at the root and under a service, and a package whose name starts as zod's. */
const PACKAGES: Record<string, string> = {
    ...zodAt('node_modules/zod'), ...zodAt('services/masker/node_modules/zod'),
    'node_modules/zodiac/package.json': '{"name":"zodiac","version":"1.0.0","type":"module","exports":"./index.js"}\n',
    'node_modules/zodiac/index.js': 'export const signs = 12;\n',
};

/** Taken: the v4 form by the surface's units.ts, what that module gives by the surface's others, and v3 anywhere by its own name. */
const TAKEN: Record<string, string> = {
    'packages/surface/src/units.ts': "export * from 'zod/v4';\n",
    'packages/surface/src/zod.ts': "import * as z from './units.ts';\nexport { z };\n",
    'packages/surface/src/keys.ts': "import { z } from './zod.ts';\nexport const Key = z;\n",
    'services/core/src/ingest/contract.ts': "import { z } from 'zod/v3';\nimport { signs } from 'zodiac';\nexport const Contract = [z, signs];\n",
};

/** Refused: each module, what it imports, and where that is installed: the bare name, v4 by its own, `zod/mini`, a type of it alone, in the surface too. */
const REFUSED: ReadonlyArray<readonly [module: string, text: string, name: string, installed: string]> = [
    ['packages/surface/src/other.ts', "import { z } from 'zod/v4';\nexport const Other = z;\n", 'zod/v4', 'node_modules/zod/v4/index.js'],
    ['services/core/src/ingest/bare.ts', "import { z } from 'zod';\nexport const Bare = z;\n", 'zod', 'node_modules/zod/index.js'],
    ['services/core/src/ingest/mini.ts', "import { z } from 'zod/mini';\nexport const Mini = z;\n", 'zod/mini', 'node_modules/zod/mini/index.js'],
    ['services/core/src/ingest/types.ts', "import type { z } from 'zod/v4';\nexport type Typed = typeof z;\n", 'zod/v4', 'node_modules/zod/v4/index.js'],
    ['services/masker/src/nested.ts', "import { z } from 'zod';\nexport const Nested = z;\n", 'zod', 'services/masker/node_modules/zod/index.js'],
];

// @lesson -- red without the rule: a contract that takes zod by its bare name takes the v4 form, and each bound it writes counts code points
// where the guide tells UTF-16 units, its suite green on every text the two count alike.
test('@lesson zod\'s v4 form, which its bare name is, is imported by the surface\'s units.ts alone, a type of it too, and v3 anywhere by its own name: the rule run over a sandbox, zod installed there or not', async () => {
    const rule = config.forbidden.find((r) => r.name === 'zod-v4-only-behind-the-surface');
    assert.equal(rule?.severity, 'error', 'missing rule: zod-v4-only-behind-the-surface');
    const { doNotFollow, tsPreCompilationDeps, enhancedResolveOptions } = config.options;
    for (const [packages, refused] of [
        [PACKAGES, REFUSED.map(([module, , , installed]) => `${module} -> ${installed}`)],
        [{}, REFUSED.map(([module, , name]) => `${module} -> ${name}`)],
    ] as const) {
        const dir = realpathSync(mkdtempSync(join(tmpdir(), 'boundaries-zod-')));
        try {
            for (const [file, text] of Object.entries({ ...packages, ...TAKEN, ...Object.fromEntries(REFUSED.map(([module, text]) => [module, text])) })) {
                mkdirSync(join(dir, dirname(file)), { recursive: true });
                writeFileSync(join(dir, file), text);
            }
            const { output } = await cruise(['services', 'packages'], {
                baseDir: dir, validate: true, ruleSet: { forbidden: [rule] }, doNotFollow, tsPreCompilationDeps, enhancedResolveOptions,
            });
            assert.ok(typeof output !== 'string', 'a cruise result, not a report');
            assert.deepEqual(output.summary.violations.map((v) => `${v.from} -> ${v.to}`).sort(), refused);
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    }
});
