// The client software alone, as the licence names it (LICENSE.md, "Client Software"): its folders and no other file of the repository. Whoever puts the
// CLI, its MCP server or the SDK in a product ships those, so a client that loads or reads one file more does not start there. So the lesson copies the
// folders the licence names to a place of their own, each once, and runs `gb` from it.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MCP_TOOLS, RELEASE } from '../../packages/sdk/src/index.ts';
import { clientSoftware } from './clientSoftware.ts';
import { REPO } from './testing/world.ts';

// @lesson -- red with a client that imports a package the licence leaves out (apps/cli/src/mcp/server.ts, the authorization's rules), or that reads a
// file outside its folders as it starts: `gb` shipped as the licence allows ends at its first line, ERR_MODULE_NOT_FOUND.
test('@lesson the folders the licence names as the client software run alone, every other file of the repository left out: gb says its version and a command\'s help, and its MCP server lists its tools; no module of theirs is loaded by an import() a command makes later', (t) => {
    const named = clientSoftware(REPO);
    assert.ok(['apps/cli', 'packages/sdk', 'packages/surface'].every((folder) => named.includes(folder)), `the control: the licence's folders read, ${named.join(', ')}`);
    const home = realpathSync(mkdtempSync(join(tmpdir(), 'gb-client-software-')));
    t.after(() => rmSync(home, { recursive: true, force: true }));
    const shipped = join(home, 'shipped');
    // One below another comes with it: copied again by its own name, it would be written over itself, which Node refuses of a link to a folder.
    const once = named.filter((folder) => !named.some((other) => folder.startsWith(`${other}/`)));
    assert.ok(once.length < named.length, 'the control: the licence names a folder below another');
    for (const folder of once) cpSync(join(REPO, folder), join(shipped, folder), { recursive: true });
    // Of npm's packages, the ones the clients name are their authors': where Node finds them, as an installation has them.
    symlinkSync(join(REPO, 'node_modules'), join(shipped, 'node_modules'));
    mkdirSync(join(home, 'config', 'genesysbrain'), { recursive: true, mode: 0o700 });
    writeFileSync(join(home, 'config', 'genesysbrain', 'config.json'), JSON.stringify({ format: 'gb-config/1', default: 'TEST', profiles: {
        TEST: { endpoint: 'https://test.example', environment: 'dev', issuer: 'https://idp.test.example', clientId: 'TEST', anchor: join(home, 'unused.json') },
    } }));
    writeFileSync(join(home, 'none.env'), '', { mode: 0o600 });
    const gb = (args: readonly string[], input = '') => {
        const env = { HOME: home, XDG_CONFIG_HOME: join(home, 'config'), XDG_STATE_HOME: join(home, 'state'), GB_CREDENTIALS: join(home, 'none.env'), PATH: '/usr/bin:/bin', TZ: 'UTC' };
        const run = spawnSync(process.execPath, [join(shipped, 'apps', 'cli', 'src', 'gb.ts'), ...args], { cwd: home, env, input, encoding: 'utf8' });
        assert.equal(run.status, 0, `gb ${args.join(' ')}: ${run.stderr}`);
        return run.stdout;
    };
    assert.deepEqual(JSON.parse(gb(['--version'])), { name: 'gb', version: RELEASE });
    assert.match(gb(['search', '--help']), /"command":"gb search"/u);
    const _meta = { 'io.modelcontextprotocol/protocolVersion': '2026-07-28', 'io.modelcontextprotocol/clientCapabilities': {} };
    const list = JSON.parse(gb(['mcp', 'serve'], `${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: { _meta } })}\n`)) as { result: { tools: Array<{ name: string }> } };
    assert.deepEqual(list.result.tools.map(({ name }) => name), MCP_TOOLS.map(({ name }) => name));
    // What no command above loads, no other loads either: the start imports every module, and none is left to an import() of a command's.
    const modules = once.flatMap((folder) => readdirSync(join(REPO, folder), { recursive: true, encoding: 'utf8' }).filter((file) => /\.ts$/u.test(file) && !/\.test\.ts$|(^|\/)testing\//u.test(file)).map((file) => join(folder, file)));
    assert.ok(modules.includes('apps/cli/src/main.ts') && modules.length > 50, 'the control: the modules read');
    assert.deepEqual(modules.filter((file) => /\bimport\s*\(/u.test(readFileSync(join(REPO, file), 'utf8'))), []);
});
