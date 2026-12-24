// What a client loads is the client software the licence names, and no other file of the repository (LICENSE.md, "Client Software"): whoever puts
// the CLI, its MCP server or the SDK in a product ships those folders alone, and a client that loads one more does not start there. Read off
// Node itself, which hands a hook each module a start of `gb` loads, its MCP server's and the SDK's among them: none of theirs is loaded later.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { GB_ENTRY, REPO } from './testing/world.ts';

/** A module Node loads first: it writes each one loaded after it on the stderr, a line each. */
const TELLS_EACH = "import { registerHooks } from 'node:module'; import { writeSync } from 'node:fs'; "
    + "registerHooks({ load(url, context, next) { writeSync(2, `${url}\\n`); return next(url, context); } });";

// @lesson -- red with a client that imports a package the licence leaves out (apps/cli/src/mcp/server.ts, the authorization's rules): `gb` shipped as
// the licence allows ends at its first line, ERR_MODULE_NOT_FOUND.
test('@lesson gb, with its MCP server and the TypeScript SDK, loads of this repository the folders the licence names as the client software, and no other file', () => {
    const [, paragraph = ''] = /^## Client Software\n\n(.+)$/mu.exec(readFileSync(join(REPO, 'LICENSE.md'), 'utf8')) ?? [];
    const named = [...paragraph.matchAll(/`([^`]+\/)`/gu)].map(([, folder]) => folder!);
    assert.ok(['apps/cli/', 'packages/sdk/', 'packages/surface/'].every((folder) => named.includes(folder)), `the control: the licence's folders read, ${named.join(', ')}`);
    const run = spawnSync(process.execPath, ['--import', `data:text/javascript,${encodeURIComponent(TELLS_EACH)}`, GB_ENTRY, '--version'], { encoding: 'utf8', env: { PATH: '/usr/bin:/bin', TZ: 'UTC' } });
    assert.equal(run.status, 0, run.stderr);
    const loaded = run.stderr.split('\n').filter((url) => url.startsWith('file:')).map((url) => relative(REPO, fileURLToPath(url)));
    assert.ok(['apps/cli/src/mcp/server.ts', 'packages/sdk/src/client.ts'].every((file) => loaded.includes(file)), `the control: the MCP server and the SDK among the ${loaded.length} loaded`);
    assert.deepEqual(loaded.filter((file) => !file.startsWith('node_modules/') && !named.some((folder) => file.startsWith(folder))), []);
});
